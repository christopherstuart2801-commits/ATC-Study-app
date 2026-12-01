export const ATTESTATION = 'unclassified, not Distribution C, not NATOPS';

const BLOCKED = [
  /distribution\s+statement\s+c/i,
  /\bNATOPS\b/i,
  /\bEDIPI\b/i,
  /\bDOD\s*ID(?:\s*NUMBER)?\b/i
];

export const DOC_TYPES = ['local_lq', 'strip_guide', 'facman_chapter', 'qual_sheet', 'other'];

export function blockedMarker(text) {
  const found = BLOCKED.find((re) => re.test(String(text || '')));
  return found ? found.source : '';
}

export function looksLikePdf(bytes) {
  return bytes && bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export function acceptedType(filename, bytes) {
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.pdf') || looksLikePdf(bytes)) return looksLikePdf(bytes) ? 'application/pdf' : '';
  if (name.endsWith('.txt') || name.endsWith('.md')) return 'text/plain';
  return '';
}

export function safeName(filename) {
  const base = String(filename || 'upload').split(/[/\\]/).pop().replace(/[^\w.\- ]+/g, '').trim();
  return (base || 'upload').slice(0, 180);
}
