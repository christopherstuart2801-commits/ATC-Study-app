// @ts-nocheck
/* Platform passkey (Face ID / fingerprint). The private key never leaves the
   device. After a verified assertion, this issues a one-time session token
   with the admin API. Public sign-up stays off. */
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from 'npm:@simplewebauthn/server@13.1.0';
import { serviceClient } from '../_shared/admin.js';
import { originFrom } from '../_shared/account.js';
import { json, empty } from '../_shared/http.js';

function bytesToB64(bytes) {
  const list = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < list.length; i++) bin += String.fromCharCode(list[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64ToBytes(value) {
  const s = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function caller(admin, req) {
  const header = req.headers.get('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const checked = await admin.auth.getUser(token);
  if (checked.error || !checked.data || !checked.data.user) return null;
  return checked.data.user;
}

async function saveChallenge(admin, row) {
  await admin.from('passkey_challenges').delete().lt('expires_at', new Date().toISOString());
  const saved = await admin.from('passkey_challenges').insert({
    profile_id: row.profile_id || null,
    kind: row.kind,
    challenge: row.challenge,
    rp_id: row.rp_id,
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString()
  }).select('id');
  if (saved.error || !saved.data || !saved.data[0]) return null;
  return saved.data[0].id;
}

async function takeChallenge(admin, id, kind, rpID) {
  const taken = await admin.from('passkey_challenges').delete().eq('id', id).select('id, profile_id, kind, challenge, rp_id, expires_at');
  const row = taken.data && taken.data[0];
  if (taken.error || !row) return null;
  if (row.kind !== kind || row.rp_id !== rpID) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

Deno.serve(async (req) => {
  const site = originFrom(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return empty(site && site.origin);
  if (req.method !== 'POST' || !site) {
    return json({ error: 'Open VECTOR ATC from the station page.' }, req.method === 'POST' ? 403 : 405, site && site.origin);
  }
  const admin = serviceClient();
  if (!admin) return json({ error: 'The station could not use Face ID.' }, 500, site.origin);

  let body = {};
  try {
    const text = await req.text();
    if (text.length > 20000) return json({ error: 'That Face ID check could not be read.' }, 400, site.origin);
    body = JSON.parse(text);
  } catch (e) {
    return json({ error: 'That Face ID check could not be read.' }, 400, site.origin);
  }

  const action = String(body.action || '');
  try {
    if (action === 'register-options') {
      const user = await caller(admin, req);
      if (!user) return json({ error: 'Sign in before turning on Face ID.' }, 200, site.origin);
      const profiles = await admin.from('profiles').select('id, username, display_name').eq('id', user.id).limit(1);
      const profile = profiles.data && profiles.data[0];
      if (profiles.error || !profile) return json({ error: 'This account has no station profile yet.' }, 200, site.origin);
      const existing = await admin.from('passkeys').select('credential_id').eq('profile_id', profile.id).eq('rp_id', site.rpID);
      const options = await generateRegistrationOptions({
        rpName: 'VECTOR ATC',
        rpID: site.rpID,
        userName: profile.username,
        userDisplayName: profile.display_name,
        userID: new TextEncoder().encode(profile.id),
        attestationType: 'none',
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          userVerification: 'required'
        },
        preferredAuthenticatorType: 'localDevice',
        excludeCredentials: ((existing && existing.data) || []).map(function (row) {
          return { id: row.credential_id, transports: ['internal'] };
        })
      });
      const challengeId = await saveChallenge(admin, {
        profile_id: profile.id,
        kind: 'registration',
        challenge: options.challenge,
        rp_id: site.rpID
      });
      if (!challengeId) return json({ error: 'The station could not start Face ID.' }, 200, site.origin);
      return json({ ok: true, challengeId: challengeId, options: options }, 200, site.origin);
    }

    if (action === 'register-verify') {
      const user = await caller(admin, req);
      if (!user) return json({ error: 'Sign in before turning on Face ID.' }, 200, site.origin);
      const row = await takeChallenge(admin, body.challengeId, 'registration', site.rpID);
      if (!row || row.profile_id !== user.id) {
        return json({ error: 'That Face ID check expired. Try again.' }, 200, site.origin);
      }
      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response: body.credential,
          expectedChallenge: row.challenge,
          expectedOrigin: site.origin,
          expectedRPID: site.rpID,
          requireUserVerification: true
        });
      } catch (err) {
        return json({ error: 'Face ID could not be checked. The password still works.' }, 200, site.origin);
      }
      const cred = verification.verified && verification.registrationInfo && verification.registrationInfo.credential;
      if (!cred || !cred.publicKey) {
        return json({ error: 'Face ID could not be checked. The password still works.' }, 200, site.origin);
      }
      const saved = await admin.from('passkeys').insert({
        profile_id: user.id,
        credential_id: cred.id,
        public_key: bytesToB64(cred.publicKey),
        counter: cred.counter || 0,
        rp_id: site.rpID,
        transports: cred.transports && cred.transports.length ? cred.transports : ['internal']
      });
      if (saved.error) return json({ error: 'Face ID could not be saved. The password still works.' }, 200, site.origin);
      return json({ ok: true }, 200, site.origin);
    }

    if (action === 'login-options') {
      const options = await generateAuthenticationOptions({
        rpID: site.rpID,
        userVerification: 'required'
      });
      const challengeId = await saveChallenge(admin, {
        kind: 'authentication',
        challenge: options.challenge,
        rp_id: site.rpID
      });
      if (!challengeId) return json({ error: 'The station could not start Face ID.' }, 200, site.origin);
      return json({ ok: true, challengeId: challengeId, options: options }, 200, site.origin);
    }

    if (action === 'login-verify') {
      const row = await takeChallenge(admin, body.challengeId, 'authentication', site.rpID);
      if (!row) return json({ error: 'That Face ID check expired. Try again.' }, 200, site.origin);
      const credId = body.credential && body.credential.id;
      const found = await admin.from('passkeys')
        .select('id, profile_id, credential_id, public_key, counter')
        .eq('credential_id', credId)
        .eq('rp_id', site.rpID)
        .limit(1);
      const passkey = found.data && found.data[0];
      if (found.error || !passkey) {
        return json({ error: 'No Face ID is saved for this site. Use your password.' }, 200, site.origin);
      }
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response: body.credential,
          expectedChallenge: row.challenge,
          expectedOrigin: site.origin,
          expectedRPID: site.rpID,
          requireUserVerification: true,
          credential: {
            id: passkey.credential_id,
            publicKey: b64ToBytes(passkey.public_key),
            counter: Number(passkey.counter) || 0
          }
        });
      } catch (err) {
        return json({ error: 'Face ID could not be checked. The password still works.' }, 200, site.origin);
      }
      if (!verification.verified) {
        return json({ error: 'Face ID could not be checked. The password still works.' }, 200, site.origin);
      }
      const next = verification.authenticationInfo ? verification.authenticationInfo.newCounter : 0;
      await admin.from('passkeys').update({
        counter: next || 0,
        last_used_at: new Date().toISOString()
      }).eq('id', passkey.id);
      const account = await admin.auth.admin.getUserById(passkey.profile_id);
      const email = account.data && account.data.user && account.data.user.email;
      if (account.error || !email) return json({ error: 'The station could not start the session.' }, 200, site.origin);
      const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: email });
      const props = (link.data && link.data.properties) || {};
      const tokenHash = props.hashed_token || props.hashedToken;
      const otpType = props.verification_type || props.verificationType || 'magiclink';
      if (link.error || !tokenHash) return json({ error: 'The station could not start the session.' }, 200, site.origin);
      return json({ ok: true, token_hash: tokenHash, type: otpType }, 200, site.origin);
    }

    return json({ error: 'That Face ID check could not be read.' }, 400, site.origin);
  } catch (err) {
    return json({ error: 'The station could not use Face ID.' }, 200, site.origin);
  }
});
