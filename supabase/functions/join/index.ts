/* Creates one account from an access code. Public sign-up stays off.
   The role and station come from the code, never from this request.
   The service-role key is read from the function environment only. */
import { serviceClient } from '../_shared/admin.js';
import { validateJoin, originFrom } from '../_shared/account.js';
import { json, empty } from '../_shared/http.js';

Deno.serve(async (req) => {
  const site = originFrom(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return empty(site && site.origin);
  if (req.method !== 'POST') return json({ error: 'That sign-up could not be read.' }, 405, site && site.origin);
  if (!site) return json({ error: 'Open VECTOR ATC from the station page.' }, 403);

  let body = {};
  try {
    const text = await req.text();
    if (text.length > 4000) return json({ error: 'That sign-up could not be read.' }, 400, site.origin);
    body = JSON.parse(text);
  } catch (e) {
    return json({ error: 'That sign-up could not be read.' }, 400, site.origin);
  }

  const checked = validateJoin(body);
  if (!checked.ok || !checked.fields) return json({ error: checked.error || 'That sign-up could not be read.' }, 200, site.origin);
  const fields = checked.fields;
  const admin = serviceClient();
  if (!admin) return json({ error: 'The station could not create the account.' }, 500, site.origin);

  const consumed = await admin.rpc('consume_access_code', { p_code: fields.accessCode });
  const grant = consumed.data && consumed.data[0];
  if (consumed.error || !grant || !grant.facility_id || !grant.role) {
    return json({ error: 'That access code is not valid.' }, 200, site.origin);
  }

  const created = await admin.auth.admin.createUser({
    email: fields.email,
    password: fields.password,
    email_confirm: true,
    app_metadata: {
      role: grant.role,
      facility_id: grant.facility_id,
      crew_id: grant.crew_id
    }
  });
  const userId = created.data && created.data.user && created.data.user.id;
  if (created.error || !userId) {
    await admin.rpc('release_access_code', { p_code: fields.accessCode });
    const msg = String((created.error && created.error.message) || '').toLowerCase();
    const code = created.error && created.error.code;
    if (msg.includes('already') || code === 'email_exists' || code === 'user_already_exists') {
      return json({ error: 'That username is not available.' }, 200, site.origin);
    }
    return json({ error: 'The station could not create the account.' }, 200, site.origin);
  }

  const profile = await admin.from('profiles').insert({
    id: userId,
    username: fields.username,
    display_name: fields.displayName,
    facility_id: grant.facility_id,
    crew_id: grant.crew_id,
    role: grant.role
  });
  if (profile.error) {
    try { await admin.auth.admin.deleteUser(userId); } catch (err) { /* release the code either way */ }
    await admin.rpc('release_access_code', { p_code: fields.accessCode });
    const msg = String(profile.error.message || '').toLowerCase();
    if (msg.includes('duplicate') || msg.includes('unique') || profile.error.code === '23505') {
      return json({ error: 'That username is not available.' }, 200, site.origin);
    }
    return json({ error: 'The station could not create the account.' }, 200, site.origin);
  }

  return json({ ok: true }, 200, site.origin);
});
