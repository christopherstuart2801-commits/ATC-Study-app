/* Removes a pending or confirmed sign-up. cs and that station's admins only.
   The service-role key stays in this function. */
import { serviceClient } from '../_shared/admin.js';
import { originFrom } from '../_shared/account.js';
import { json, empty } from '../_shared/http.js';

Deno.serve(async (req) => {
  const site = originFrom(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return empty(site && site.origin);
  if (req.method !== 'POST' || !site) return json({ error: 'That request was refused.' }, 403, site && site.origin);
  const admin = serviceClient();
  if (!admin) return json({ error: 'The station could not remove the account.' }, 500, site.origin);

  const header = req.headers.get('Authorization') || '';
  const jwt = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const who = await admin.auth.getUser(jwt);
  const uid = who.data && who.data.user && who.data.user.id;
  if (!uid) return json({ error: 'Sign in as a station admin.' }, 200, site.origin);

  let body: { id?: string } = {};
  try { body = JSON.parse(await req.text()); } catch (e) {
    return json({ error: 'That request was refused.' }, 400, site.origin);
  }
  const id = String(body.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'That sign-up was not found.' }, 200, site.origin);

  const me = await admin.from('profiles').select('username, role, facility_id, email_confirmed_at').eq('id', uid).limit(1);
  const mine = me.data && me.data[0];
  if (!mine || !mine.email_confirmed_at) return json({ error: 'Sign in as a station admin.' }, 200, site.origin);

  const rowRes = await admin.from('signup_log').select('id, user_id, facility_id').eq('id', id).limit(1);
  const row = rowRes.data && rowRes.data[0];
  if (!row || !row.user_id) return json({ error: 'That sign-up was not found.' }, 200, site.origin);
  const allowed = mine.username === 'cs'
    || ((mine.role === 'station_admin' || mine.role === 'owner') && mine.facility_id === row.facility_id);
  if (!allowed || row.user_id === uid) return json({ error: 'You cannot remove that account.' }, 200, site.origin);

  const target = await admin.from('profiles').select('role, username').eq('id', row.user_id).limit(1);
  const person = target.data && target.data[0];
  if (person && (person.role === 'owner' || person.username === 'cs')) {
    return json({ error: 'You cannot remove that account.' }, 200, site.origin);
  }

  await admin.from('signup_confirms').delete().eq('user_id', row.user_id);
  const deleted = await admin.auth.admin.deleteUser(row.user_id);
  if (deleted.error) return json({ error: 'The station could not remove the account.' }, 200, site.origin);
  return json({ ok: true }, 200, site.origin);
});
