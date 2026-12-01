import { chunksForFacility, isAnswerKey, normalizeQuote, verifyItem } from './verify.js';

function cleanCites(item, chunks) {
  return (item.citations || []).map((cite) => {
    const quote = String(cite.quote || '').slice(0, 2000);
    const needle = normalizeQuote(quote);
    const hit = needle.length >= 12
      ? (chunks || []).find((chunk) => normalizeQuote(chunk.body || '').includes(needle))
      : null;
    return {
      upload_id: hit ? hit.upload_id : null,
      locator: String((hit && hit.locator) || cite.locator || '').slice(0, 200),
      quote: quote
    };
  }).filter((cite) => cite.upload_id && cite.locator && cite.quote.trim().length >= 12);
}

function publicId(prefix, kind, jobId, n) {
  return prefix + ' DRAFT ' + kind + ' ' + jobId + '-' + n;
}

export function parseModelJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const data = JSON.parse(raw);
  return {
    positions: Array.isArray(data.positions) ? data.positions : [],
    lessons: Array.isArray(data.lessons) ? data.lessons : [],
    acads: Array.isArray(data.acads) ? data.acads : [],
    quizlets: Array.isArray(data.quizlets) ? data.quizlets : [],
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : []
  };
}

export function buildDrafts(input) {
  const chunks = chunksForFacility(input.chunks, input.facilityId);
  const drafts = { positions: [], lessons: [], acads: [], quizlets: [], flashcards: [] };
  let dropped = 0;
  let n = 1;
  const known = Object.assign({}, input.positionsByCode || {});

  (input.model.positions || []).forEach((item) => {
    if (isAnswerKey(item)) { dropped += 1; return; }
    const code = String(item.code || '').toLowerCase();
    if (!/^[a-z0-9]{1,12}$/.test(code) || known[code]) return;
    known[code] = 0;
    drafts.positions.push({
      facility_id: input.facilityId,
      code: code,
      name: String(item.name || code).slice(0, 160),
      area: item.area === 'Radar' ? 'Radar' : 'Tower',
      origin: 'generated',
      state: 'draft',
      verify_status: verifyItem(item, chunks),
      job_id: input.jobId,
      cites: cleanCites(item, chunks)
    });
  });

  (input.model.lessons || []).forEach((item) => {
    if (isAnswerKey(item)) { dropped += 1; return; }
    drafts.lessons.push({
      facility_id: input.facilityId,
      public_id: publicId(input.prefix, 'LESSON', input.jobId, n++),
      title: String(item.title || 'Untitled lesson').slice(0, 200),
      summary: item.summary ? String(item.summary).slice(0, 4000) : null,
      kind: item.kind === 'no_acad' ? 'no_acad' : 'acad',
      origin: 'generated',
      state: 'draft',
      verify_status: verifyItem(item, chunks),
      job_id: input.jobId,
      position_codes: (item.position_codes || []).map((code) => String(code).toLowerCase()),
      cites: cleanCites(item, chunks)
    });
  });

  (input.model.acads || []).forEach((item) => {
    if (isAnswerKey(item)) { dropped += 1; return; }
    drafts.acads.push({
      facility_id: input.facilityId,
      public_id: publicId(input.prefix, 'ACAD', input.jobId, n++),
      title: String(item.title || 'Untitled ACAD').slice(0, 200),
      summary: item.summary ? String(item.summary).slice(0, 4000) : null,
      lesson_title: String(item.lesson_title || ''),
      origin: 'generated',
      state: 'draft',
      verify_status: verifyItem(item, chunks),
      job_id: input.jobId,
      cites: cleanCites(item, chunks)
    });
  });

  (input.model.quizlets || []).forEach((item) => {
    if (isAnswerKey(item)) { dropped += 1; return; }
    drafts.quizlets.push({
      facility_id: input.facilityId,
      title: String(item.title || 'Untitled set').slice(0, 200),
      position_code: String(item.position_code || '').toLowerCase(),
      origin: 'generated',
      state: 'draft',
      verify_status: verifyItem(item, chunks),
      job_id: input.jobId,
      cites: cleanCites(item, chunks)
    });
  });

  (input.model.flashcards || []).forEach((item) => {
    if (isAnswerKey(item)) { dropped += 1; return; }
    drafts.flashcards.push({
      facility_id: input.facilityId,
      quizlet_title: String(item.quizlet_title || ''),
      prompt: String(item.prompt || '').slice(0, 1000),
      answer: String(item.answer || '').slice(0, 2000),
      origin: 'generated',
      state: 'draft',
      verify_status: verifyItem(item, chunks),
      job_id: input.jobId,
      cites: cleanCites(item, chunks)
    });
  });

  const all = drafts.positions.concat(drafts.lessons, drafts.acads, drafts.quizlets, drafts.flashcards);
  if (all.some((row) => row.state === 'approved')) {
    throw new Error('draft builder tried to approve an item');
  }
  return { drafts: drafts, dropped: dropped };
}
