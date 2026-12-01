export function normalizeQuote(value) {
  return String(value || '')
    .replace(/\u00ad/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function quoteFound(quote, chunks) {
  const needle = normalizeQuote(quote);
  if (needle.length < 12) return false;
  return (chunks || []).some((chunk) => normalizeQuote(chunk.body || chunk.text || '').includes(needle));
}

export function isAnswerKey(item) {
  const blob = JSON.stringify(item || {}).toLowerCase();
  return /answer\s*key|exam\s*key|test\s*key|correct\s+answers?\s*:/.test(blob);
}

export function chunksForFacility(chunks, facilityId) {
  return (chunks || []).filter((chunk) => chunk.facility_id === facilityId);
}

export function verifyItem(item, chunks) {
  const cites = Array.isArray(item && item.citations) ? item.citations : [];
  if (!cites.length) return 'failed';
  const ok = cites.every((cite) => quoteFound(cite.quote, chunks.filter((chunk) => {
    return !cite.upload_id || String(chunk.upload_id) === String(cite.upload_id);
  })));
  return ok ? 'passed' : 'failed';
}

export const SYSTEM_PROMPT = [
  'You draft study material for one air station.',
  'Use only the chunks in the user message. Do not use any other station, the web, or outside knowledge.',
  'Every item needs at least one citation with upload_id, locator, and a verbatim quote of at least 12 characters that appears in that chunk.',
  'Do not write an exam, a scored test, or an answer key.',
  'A flashcard answer is a short fact from the source.',
  'Return JSON with keys positions, lessons, acads, quizlets, and flashcards.'
].join(' ');

export function buildMessages(chunks) {
  const packed = (chunks || []).map((chunk) => ({
    upload_id: chunk.upload_id,
    locator: chunk.locator,
    text: chunk.body
  }));
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify({ chunks: packed }) }
  ];
}
