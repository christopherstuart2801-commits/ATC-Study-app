/* Shared sign-up checks. No network and no secrets. The join function is the
   only writer of role and station. */

const RANKS = {
  pvt: 1, pfc: 1, lcpl: 1, cpl: 1, sgt: 1, ssgt: 1, gysgt: 1, msgt: 1,
  '1stsgt': 1, mgysgt: 1, sgtmaj: 1,
  '2ndlt': 1, '2lt': 1, '1stlt': 1, '1lt': 1, capt: 1, maj: 1, ltcol: 1, col: 1,
  wo: 1, cwo: 1, cwo2: 1, cwo3: 1, cwo4: 1, cwo5: 1,
  sr: 1, sa: 1, sn: 1, po3: 1, po2: 1, po1: 1, cpo: 1, scpo: 1, mcpo: 1,
  ens: 1, ltjg: 1, lt: 1, lcdr: 1, cdr: 1,
  civ: 1
};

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

function tokens(value) {
  return String(value || '').toLowerCase().replace(/\./g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
}

function emailFor(username) {
  return String(username || '') + '@users.vector.invalid';
}

function validateJoin(body) {
  const src = body && typeof body === 'object' ? body : {};
  const accessCode = String(src.accessCode || '').replace(/\s+/g, '').toUpperCase();
  const displayName = String(src.displayName || '').replace(/\s+/g, ' ').trim();
  const username = String(src.username || '').trim().toLowerCase();
  const password = String(src.password || '');

  if (!/^[A-Z0-9]{6,12}$/.test(accessCode)) {
    return { ok: false, error: 'Enter the access code from your station.' };
  }
  if (displayName.length < 3 || displayName.length > 80 || !/[a-z]/i.test(displayName) || /\d{9,}/.test(displayName) || /edip/i.test(displayName)) {
    return { ok: false, error: 'Enter a display name that includes your rank.' };
  }
  if (!tokens(displayName).some(function (word) { return RANKS[word]; })) {
    return { ok: false, error: 'Enter a display name that includes your rank.' };
  }
  if (!/^[a-z0-9._-]{1,80}$/.test(username) || /^[0-9]+$/.test(username)) {
    return { ok: false, error: 'Use operating initials for the username.' };
  }
  if (password.length < 8 || password.length > 72) {
    return { ok: false, error: 'Use at least 8 characters for the password.' };
  }
  return {
    ok: true,
    fields: {
      accessCode: accessCode,
      displayName: displayName,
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

export { RANKS, emailFor, validateJoin, originFrom };
