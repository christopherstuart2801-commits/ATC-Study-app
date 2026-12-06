/* Password reset. The reply never says whether an email has an account.
   Only a hash of the token is stored. The service-role key stays here. */
import { serviceClient } from '../_shared/admin.js';
import { originFrom, httpsAppUrl, emailFor } from '../_shared/account.js';
import { json, empty } from '../_shared/http.js';

type Admin = NonNullable<ReturnType<typeof serviceClient>>;

const HOUR = 60 * 60 * 1000;
const GENERIC = 'If that email has an account, a reset link is on its way.';

Deno.serve(async (req) => {
  const site = originFrom(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return empty(site && site.origin);
  if (req.method !== 'POST') return json({ error: 'That request could not be read.' }, 405, site && site.origin);
  if (!site) return json({ error: 'Open VECTOR ATC from the station page.' }, 403);

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text.length > 4000) return json({ error: 'That request could not be read.' }, 400, site.origin);
    body = JSON.parse(text);
  } catch (e) {
    return json({ error: 'That request could not be read.' }, 400, site.origin);
  }

  const admin = serviceClient();
  if (!admin) return json({ error: 'The station could not send the reset.' }, 500, site.origin);

  if (body.password) return finishReset(admin, body, site.origin);
  return askReset(admin, req, body, site.origin);
});

function clientIp(req: Request) {
  const fwd = req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '';
  const ip = fwd.split(',')[0].trim();
  if (/^[\d.a-fA-F:]+$/.test(ip) && ip.length <= 64) return ip;
  return '';
}

async function sha256(value: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function tooMany(admin: Admin, bucket: string, limit: number) {
  const since = new Date(Date.now() - HOUR).toISOString();
  const old = new Date(Date.now() - 2 * HOUR).toISOString();
  try { await admin.from('signup_throttle').delete().lt('created_at', old); } catch (err) { /* keep going */ }
  const rows = await admin.from('signup_throttle').select('id', { count: 'exact', head: true }).eq('bucket', bucket).gte('created_at', since);
  if (rows.error) return false;
  return (rows.count || 0) >= limit;
}

async function markAttempt(admin: Admin, bucket: string) {
  try { await admin.from('signup_throttle').insert({ bucket: bucket }); } catch (err) { /* the limit still counted when the table is present */ }
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let raw = '';
  bytes.forEach((b) => { raw += String.fromCharCode(b); });
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function askReset(admin: Admin, req: Request, body: Record<string, unknown>, origin: string) {
  const email = String(body.email || '').trim().toLowerCase();
  const ip = clientIp(req);
  const ipKey = 'reset-ip:' + await sha256(ip || 'unknown');
  const emailKey = 'reset:' + await sha256(email || 'blank');
  const limited = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || email.length > 120
    || await tooMany(admin, ipKey, 5)
    || await tooMany(admin, emailKey, 5);
  await markAttempt(admin, ipKey);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) await markAttempt(admin, emailKey);
  if (limited) return json({ ok: true, message: GENERIC }, 200, origin);

  const found = await admin.from('profiles').select('id, username, email_confirmed_at, first_name').eq('contact_email', email).limit(1);
  const row = found.data && found.data[0];
  if (found.error || !row || row.username === 'cs') return json({ ok: true, message: GENERIC }, 200, origin);

  const now = new Date().toISOString();
  await admin.from('password_resets').update({ used_at: now }).eq('user_id', row.id).is('used_at', null);
  const token = randomToken();
  const saved = await admin.from('password_resets').insert({
    user_id: row.id,
    token_hash: await sha256(token),
    expires_at: new Date(Date.now() + HOUR).toISOString()
  });
  if (!saved.error) await sendReset(email, row.first_name || 'there', row.username, token);
  return json({ ok: true, message: GENERIC }, 200, origin);
}

function resetLink(token: string) {
  const url = new URL(httpsAppUrl(Deno.env.get('VECTOR_APP_URL')));
  url.searchParams.set('reset', token);
  return url.href;
}

async function sendReset(email: string, firstName: string, username: string, token: string) {
  const secret = Deno.env.get('WELCOME_HOOK_SECRET') || '';
  if (!secret) return;
  const url = Deno.env.get('WELCOME_WORKER_URL') || 'https://vector-build.vector-atc.workers.dev/api/welcome';
  try {
    const sent = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify({
        kind: 'reset',
        to: email,
        firstName: firstName,
        username: username,
        resetUrl: resetLink(token)
      })
    });
    if (!sent.ok) console.error('reset note not sent: worker status', sent.status);
  } catch (err) { console.error('reset note not sent: worker unreachable'); /* the same reply is sent even if the note does not go out */ }
}

async function finishReset(admin: Admin, body: Record<string, unknown>, origin: string) {
  const token = String(body.reset || '');
  const password = String(body.password || '');
  const again = String(body.password2 || '');
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) {
    return json({ error: 'That reset link is no longer valid.' }, 200, origin);
  }
  if (password.length < 8 || password.length > 72 || password !== again) {
    return json({ error: 'Use at least 8 characters, and enter the password twice.' }, 200, origin);
  }
  const hash = await sha256(token);
  const found = await admin.from('password_resets').select('id, user_id, expires_at, used_at').eq('token_hash', hash).limit(1);
  const row = found.data && found.data[0];
  if (found.error || !row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: 'That reset link is no longer valid.' }, 200, origin);
  }
  const profile = await admin.from('profiles').select('id, username, email_confirmed_at').eq('id', row.user_id).limit(1);
  const person = profile.data && profile.data[0];
  if (!person || person.username === 'cs') {
    return json({ error: 'That reset link is no longer valid.' }, 200, origin);
  }
  const now = new Date().toISOString();
  const spent = await admin.from('password_resets').update({ used_at: now }).eq('id', row.id).is('used_at', null).select('id');
  if (spent.error || !spent.data || !spent.data.length) {
    return json({ error: 'That reset link is no longer valid.' }, 200, origin);
  }
  const updated = await admin.auth.admin.updateUserById(person.id, { password: password });
  if (updated.error) return json({ error: 'The station could not set the password.' }, 200, origin);
  if (!person.email_confirmed_at) {
    await admin.from('profiles').update({ email_confirmed_at: now }).eq('id', person.id);
    await admin.from('signup_log').update({ confirmed_at: now }).eq('user_id', person.id).is('confirmed_at', null);
  }
  await admin.from('password_resets').update({ used_at: now }).eq('user_id', person.id).is('used_at', null);
  const account = await admin.auth.admin.getUserById(person.id);
  const authEmail = (account.data && account.data.user && account.data.user.email) || emailFor(person.username);
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: authEmail });
  const props = ((link.data && link.data.properties) || {}) as {
    hashed_token?: string;
    hashedToken?: string;
    verification_type?: string;
    verificationType?: string;
  };
  const tokenHash = props.hashed_token || props.hashedToken;
  const otpType = props.verification_type || props.verificationType || 'magiclink';
  if (link.error || !tokenHash) return json({ ok: true, signedIn: false }, 200, origin);
  return json({ ok: true, signedIn: true, token_hash: tokenHash, type: otpType }, 200, origin);
}
