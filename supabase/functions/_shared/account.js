/* Shared sign-up checks. No network and no secrets. The join function is the
   only writer of role and station. */

const HOSTS = {
  'christopherstuart2801-commits.github.io': true,
  'vector-atc.pages.dev': true,
  'vectoratc.dev': true,
  'www.vectoratc.dev': true,
  localhost: true,
  '127.0.0.1': true
};

function allowedHost(host) {
  if (HOSTS[host]) return true;
  return host.endsWith('.vector-atc.pages.dev') && host.length > '.vector-atc.pages.dev'.length;
}

function emailFor(username) {
  return String(username || '') + '@users.vector.invalid';
}

function namePart(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function suggestUsername(firstName, lastName) {
  const first = namePart(firstName);
  const last = namePart(lastName);
  if (!first || !last) return '';
  const username = (first + '.' + last).slice(0, 80);
  if (!/^[a-z0-9._-]{1,80}$/.test(username) || /^[0-9]+$/.test(username)) return '';
  return username;
}

function usernameCandidates(firstName, lastName, limit) {
  const base = suggestUsername(firstName, lastName);
  if (!base) return [];
  const max = limit || 20;
  const out = [base];
  for (let n = 2; out.length < max; n++) {
    const next = (base + String(n)).slice(0, 80);
    if (!/^[a-z0-9._-]{1,80}$/.test(next)) break;
    out.push(next);
  }
  return out;
}

function cleanName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function validPersonName(value) {
  return value.length >= 1 && value.length <= 40 && /[a-z]/i.test(value) && !/\d{6,}/.test(value) && !/edip/i.test(value);
}

function validateJoin(body) {
  const src = body && typeof body === 'object' ? body : {};
  const accessCode = String(src.accessCode || '').replace(/\s+/g, '').toUpperCase();
  const firstName = cleanName(src.firstName);
  const lastName = cleanName(src.lastName);
  const contactEmail = String(src.contactEmail || '').trim().toLowerCase();
  const password = String(src.password || '');

  if (!/^[A-Z0-9]{6,12}$/.test(accessCode)) {
    return { ok: false, error: 'Enter the access code from your station.' };
  }
  if (!validPersonName(firstName) || !validPersonName(lastName)) {
    return { ok: false, error: 'Enter your first and last name.' };
  }
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(contactEmail) || contactEmail.length > 120 || /\d{9,}/.test(contactEmail)) {
    return { ok: false, error: 'Enter a personal email address.' };
  }
  const username = suggestUsername(firstName, lastName);
  if (!username) {
    return { ok: false, error: 'Enter your first and last name.' };
  }
  if (password.length < 8 || password.length > 72) {
    return { ok: false, error: 'Use at least 8 characters for the password.' };
  }
  return {
    ok: true,
    fields: {
      accessCode: accessCode,
      firstName: firstName,
      lastName: lastName,
      displayName: firstName + ' ' + lastName,
      contactEmail: contactEmail,
      username: username,
      password: password,
      email: emailFor(username)
    }
  };
}

/* github.io, pages.dev, and vectoratc.dev do not share one parent RP ID.
   Preview hosts under vector-atc.pages.dev are allowed. The RP ID is the host
   that is open now, so a passkey saved on one host is not offered on another.
   www.vectoratc.dev and vectoratc.dev are separate hosts for the same reason. */
function originFrom(header) {
  let url;
  try { url = new URL(String(header || '').trim()); } catch (e) { return null; }
  const host = String(url.hostname || '').toLowerCase();
  if (!allowedHost(host)) return null;
  const loop = host === 'localhost' || host === '127.0.0.1';
  if (url.protocol !== 'https:' && !(loop && url.protocol === 'http:')) return null;
  if (url.username || url.password) return null;
  return { origin: url.origin, rpID: host };
}

const APP_URL = 'https://vectoratc.dev/';

function httpsAppUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return APP_URL;
  let url;
  try { url = new URL(raw); } catch (e) { return APP_URL; }
  if (url.protocol !== 'https:' || !url.hostname) return APP_URL;
  return url.href;
}

export { emailFor, suggestUsername, usernameCandidates, validateJoin, originFrom, httpsAppUrl };
