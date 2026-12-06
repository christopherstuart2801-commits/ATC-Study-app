/* Opens a student account. The station comes from the request and must exist.
   The role is always student. The personal email stays pending until the
   one-time link in the welcome note is used. The service-role key stays here. */
import { serviceClient } from '../_shared/admin.js';
import { validateJoin, originFrom, emailFor, usernameCandidates, httpsAppUrl } from '../_shared/account.js';
import { json, empty } from '../_shared/http.js';

type Admin = NonNullable<ReturnType<typeof serviceClient>>;

const HOUR = 60 * 60 * 1000;

Deno.serve(async (req) => {
  const site = originFrom(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return empty(site && site.origin);
  if (req.method !== 'POST') return json({ error: 'That sign-up could not be read.' }, 405, site && site.origin);
  if (!site) return json({ error: 'Open VECTOR ATC from the station page.' }, 403);

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text.length > 4000) return json({ error: 'That sign-up could not be read.' }, 400, site.origin);
    body = JSON.parse(text);
  } catch (e) {
    return json({ error: 'That sign-up could not be read.' }, 400, site.origin);
  }

  const admin = serviceClient();
  if (!admin) return json({ error: 'The station could not create the account.' }, 500, site.origin);
  const ip = clientIp(req);

  if (body.stations === true) {
    const listed = await listStations(admin, body.accessCode);
    return json(listed, 200, site.origin);
  }
  if (body.confirm) {
    const done = await confirmToken(admin, body.confirm);
    return json(done.ok ? { ok: true } : { error: done.error }, 200, site.origin);
  }
  if (body.resend === true) {
    const again = await resendConfirm(admin, req, ip);
    return json(again.ok ? { ok: true } : { error: again.error }, 200, site.origin);
  }

  const checked = validateJoin(body);
  if (!checked.ok || !checked.fields) return json({ error: checked.error || 'That sign-up could not be read.' }, 200, site.origin);
  const fields = checked.fields;

  const ipKey = 'ip:' + await sha256(ip || 'unknown');
  if (await tooMany(admin, ipKey, 5)) {
    return json({ error: 'Too many sign-ups from this network. Try again in an hour.' }, 200, site.origin);
  }
  await markAttempt(admin, ipKey);

  const station = await admin.from('facilities').select('id, name, active').eq('id', fields.facilityId).limit(1);
  const place = station.data && station.data[0];
  if (station.error || !place || place.active === false) {
    return json({ error: 'Choose a station.' }, 200, site.origin);
  }
  const crews = await admin.from('facility_crews').select('id').eq('facility_id', place.id).order('id', { ascending: true }).limit(1);
  const crewId = crews.data && crews.data[0] && crews.data[0].id;
  if (!crewId) return json({ error: 'That station is not ready for sign-up.' }, 200, site.origin);

  const dup = await admin.from('profiles').select('id').eq('contact_email', fields.contactEmail).limit(1);
  if (dup.data && dup.data[0]) return json({ error: 'That email is already on an account.' }, 200, site.origin);

  const made = await createAccount(admin, fields, { facility_id: place.id, crew_id: crewId, name: place.name || place.id });
  if (made.error || !made.username || !made.userId) {
    return json({ error: made.error || 'The station could not create the account.' }, 200, site.origin);
  }

  const logged = await admin.from('signup_log').insert({
    user_id: made.userId,
    display_name: fields.displayName,
    email: fields.contactEmail,
    facility_id: place.id,
    signup_ip: ip || 'unknown'
  });
  if (logged.error) {
    try { await admin.auth.admin.deleteUser(made.userId); } catch (err) { /* drop the unfinished account */ }
    return json({ error: 'The station could not create the account.' }, 200, site.origin);
  }

  const token = await issueConfirm(admin, made.userId);
  if (!token) {
    try { await admin.auth.admin.deleteUser(made.userId); } catch (err) { /* drop the unfinished account */ }
    return json({ error: 'The station could not create the account.' }, 200, site.origin);
  }
  await sendWelcome(fields, place.name || place.id, made.username, token);
  return json({ ok: true, username: made.username, pending: true }, 200, site.origin);
});

async function listStations(admin: Admin, accessCode: unknown) {
  const found = await admin.from('facilities').select('id, name').eq('active', true).order('id');
  const stations = (found.data || []).map((row) => ({ id: row.id, name: row.name || row.id }));
  let selected = '';
  const code = String(accessCode || '').replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z0-9]{6,12}$/.test(code)) {
    const looked = await lookupCode(admin, code);
    if (looked) selected = looked;
  }
  return { ok: true, stations: stations, selected: selected };
}

async function lookupCode(admin: Admin, code: string) {
  const found = await admin.from('access_codes')
    .select('facility_id, max_uses, use_count, expires_at, revoked_at')
    .eq('code', code)
    .limit(1);
  const row = found.data && found.data[0];
  const expired = row && row.expires_at && new Date(row.expires_at).getTime() < Date.now();
  const spent = row && row.max_uses != null && row.use_count >= row.max_uses;
  if (found.error || !row || row.revoked_at || expired || spent) return '';
  return String(row.facility_id || '');
}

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

function nameTaken(err: { message?: string; code?: string } | null) {
  const msg = String((err && err.message) || '').toLowerCase();
  const code = err && err.code;
  if (msg.includes('contact_email')) return false;
  return msg.includes('already') || msg.includes('duplicate') || msg.includes('unique')
    || code === 'email_exists' || code === 'user_already_exists' || code === '23505';
}

async function createAccount(admin: Admin, fields: {
  password: string; displayName: string; firstName: string; lastName: string; contactEmail: string; facilityId: string;
}, place: { facility_id: string; crew_id: number; name: string }) {
  const names = usernameCandidates(fields.firstName, fields.lastName, 20);
  for (let i = 0; i < names.length; i++) {
    const username = names[i];
    const created = await admin.auth.admin.createUser({
      email: emailFor(username),
      password: fields.password,
      email_confirm: true,
      app_metadata: {
        role: 'student',
        facility_id: place.facility_id,
        crew_id: place.crew_id
      }
    });
    const userId = created.data && created.data.user && created.data.user.id;
    if (created.error || !userId) {
      if (nameTaken(created.error)) continue;
      return { error: 'The station could not create the account.' };
    }
    const profile = await admin.from('profiles').insert({
      id: userId,
      username: username,
      display_name: fields.displayName,
      first_name: fields.firstName,
      last_name: fields.lastName,
      contact_email: fields.contactEmail,
      facility_id: place.facility_id,
      crew_id: place.crew_id,
      role: 'student'
    });
    if (!profile.error) return { username: username, userId: userId };
    try { await admin.auth.admin.deleteUser(userId); } catch (err) { /* try the next username */ }
    const msg = String(profile.error.message || '').toLowerCase();
    if (msg.includes('contact_email')) return { error: 'That email is already on an account.' };
    if (nameTaken(profile.error)) continue;
    return { error: 'The station could not create the account.' };
  }
  return { error: 'The station could not create the account.' };
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let raw = '';
  bytes.forEach((b) => { raw += String.fromCharCode(b); });
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function issueConfirm(admin: Admin, userId: string) {
  const token = randomToken();
  const hash = await sha256(token);
  const expires = new Date(Date.now() + 24 * HOUR).toISOString();
  const saved = await admin.from('signup_confirms').insert({
    user_id: userId,
    token_hash: hash,
    expires_at: expires
  });
  if (saved.error) return '';
  return token;
}

function confirmLink(token: string) {
  const url = new URL(httpsAppUrl(Deno.env.get('VECTOR_APP_URL')));
  url.searchParams.set('confirm', token);
  return url.href;
}

async function sendWelcome(fields: { firstName: string; contactEmail: string }, stationName: string, username: string, token: string) {
  const secret = Deno.env.get('WELCOME_HOOK_SECRET') || '';
  if (!secret || !fields.contactEmail) return;
  const url = Deno.env.get('WELCOME_WORKER_URL') || 'https://vector-build.vector-atc.workers.dev/api/welcome';
  try {
    const sent = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify({
        to: fields.contactEmail,
        firstName: fields.firstName,
        stationName: stationName,
        username: username,
        appUrl: httpsAppUrl(Deno.env.get('VECTOR_APP_URL')),
        confirmUrl: confirmLink(token)
      })
    });
    if (!sent.ok) console.error('welcome note not sent: worker status', sent.status);
  } catch (err) { console.error('welcome note not sent: worker unreachable'); /* the account exists even if the note does not send */ }
}

async function confirmToken(admin: Admin, tokenValue: unknown) {
  const token = String(tokenValue || '');
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return { error: 'That confirmation link is no longer valid.' };
  const hash = await sha256(token);
  const found = await admin.from('signup_confirms').select('id, user_id, expires_at, used_at').eq('token_hash', hash).limit(1);
  const row = found.data && found.data[0];
  if (found.error || !row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    return { error: 'That confirmation link is no longer valid.' };
  }
  const now = new Date().toISOString();
  const profile = await admin.from('profiles').update({ email_confirmed_at: now }).eq('id', row.user_id);
  if (profile.error) return { error: 'The station could not confirm the account.' };
  await admin.from('signup_log').update({ confirmed_at: now }).eq('user_id', row.user_id);
  await admin.from('signup_confirms').update({ used_at: now }).eq('id', row.id);
  return { ok: true };
}

async function resendConfirm(admin: Admin, req: Request, ip: string) {
  const header = req.headers.get('Authorization') || '';
  const jwt = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const who = await admin.auth.getUser(jwt);
  const uid = who.data && who.data.user && who.data.user.id;
  if (!uid) return { error: 'Sign in to resend the confirmation.' };
  const profile = await admin.from('profiles').select('contact_email, email_confirmed_at, first_name, facility_id, username').eq('id', uid).limit(1);
  const row = profile.data && profile.data[0];
  if (!row || !row.contact_email) return { error: 'The station could not resend the confirmation.' };
  if (row.email_confirmed_at) return { ok: true };
  const emailKey = 'resend:' + await sha256(row.contact_email);
  const ipKey = 'resend-ip:' + await sha256(ip || 'unknown');
  if (await tooMany(admin, emailKey, 3) || await tooMany(admin, ipKey, 5)) {
    return { error: 'Wait a while before sending another confirmation.' };
  }
  await markAttempt(admin, emailKey);
  await markAttempt(admin, ipKey);
  const now = new Date().toISOString();
  await admin.from('signup_confirms').update({ used_at: now }).eq('user_id', uid).is('used_at', null);
  const token = await issueConfirm(admin, uid);
  if (!token) return { error: 'The station could not resend the confirmation.' };
  const fac = await admin.from('facilities').select('name').eq('id', row.facility_id).limit(1);
  const name = (fac.data && fac.data[0] && fac.data[0].name) || row.facility_id;
  await sendWelcome({
    firstName: row.first_name || 'there',
    contactEmail: row.contact_email
  }, name, row.username, token);
  return { ok: true };
}
