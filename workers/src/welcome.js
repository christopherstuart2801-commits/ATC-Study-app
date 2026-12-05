/* Welcome note after sign-up. Plain text is the message. HTML is the same
   words with one button. No secrets and no personnel identifier. */

const FROM = { email: 'vector@vectoratc.dev', name: 'VECTOR ATC' };

function clean(value, max) {
  return String(value || '').replace(/[\r\n<>]/g, ' ').trim().slice(0, max || 80);
}

function welcomeLetter(input) {
  const first = clean(input && input.firstName, 40) || 'there';
  const station = clean(input && input.stationName, 80) || 'your station';
  const username = clean(input && input.username, 80);
  const appUrl = /^https:\/\/[a-z0-9.-]+\/?$/i.test(String(input && input.appUrl || ''))
    ? String(input.appUrl)
    : 'https://vectoratc.dev/';
  const subject = 'Your VECTOR ATC account';
  const text = [
    'Hello ' + first + ',',
    '',
    'Your VECTOR ATC account for ' + station + ' is ready.',
    'You sign in as ' + username + '.',
    '',
    'Open the app:',
    appUrl,
    '',
    'Put VECTOR on your Home Screen',
    '',
    'iPhone, in Safari: tap Share, then Add to Home Screen.',
    'A Home Screen icon keeps its own sign-in, separate from Safari. Open the icon and tap Sign in with Face ID once.',
    '',
    'Android, in Chrome: tap the menu, then Add to Home screen or Install app.',
    '',
    'VECTOR ATC'
  ].join('\n');
  const html = [
    '<div style="font-family:Georgia,Times,serif;color:#1d1d1f;max-width:32rem;margin:0 auto;padding:24px">',
    '<p style="font-size:28px;margin:0 0 12px">Hello ' + first + '</p>',
    '<p>Your VECTOR ATC account for ' + station + ' is ready.</p>',
    '<p>You sign in as <b>' + username + '</b>.</p>',
    '<p><a href="' + appUrl + '" style="display:inline-block;background:#1d1d1f;color:#fff;text-decoration:none;padding:12px 18px;border-radius:12px">Open VECTOR</a></p>',
    '<p><b>iPhone, in Safari.</b> Tap Share, then Add to Home Screen. A Home Screen icon keeps its own sign-in, separate from Safari. Open the icon and tap Sign in with Face ID once.</p>',
    '<p><b>Android, in Chrome.</b> Tap the menu, then Add to Home screen or Install app.</p>',
    '</div>'
  ].join('');
  return { from: FROM, subject: subject, text: text, html: html };
}

function sameSecret(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (!left || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export { welcomeLetter, sameSecret, FROM };
